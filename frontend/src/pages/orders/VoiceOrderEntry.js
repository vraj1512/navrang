import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ArrowLeft, Mic, StopCircle, CheckCircle2, Star, AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { postFormData } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';

/**
 * 🎤 VOICE ORDER ENTRY - AI-Powered Speech-to-Order
 *
 * Full implementation with:
 * - MediaRecorder API for audio recording
 * - Upload to /api/ai/voice/extract-order
 * - Auto-fill order form with extracted data
 * - Gujarati, Hindi, English support
 */
const VoiceOrderEntry = () => {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [isRecording, setIsRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [extractedData, setExtractedData] = useState(null);
  const [recordingTime, setRecordingTime] = useState(0);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);

  const STORAGE_KEY = 'navrang_voice_order_draft';

  useEffect(() => {
    restoreDraftFromStorage();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (extractedData) {
      saveDraftToStorage();
    }
  }, [extractedData]);

  const saveDraftToStorage = () => {
    if (extractedData) {
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
          extractedData,
          savedAt: new Date().toISOString()
        }));
      } catch (e) {
        console.error('Error saving voice order draft:', e);
      }
    }
  };

  const restoreDraftFromStorage = () => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const draft = JSON.parse(saved);
        const savedTime = new Date(draft.savedAt);
        const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
        
        if (savedTime > hourAgo && draft.extractedData) {
          setExtractedData(draft.extractedData);
          toast.info('Restored your previous voice order draft');
        } else {
          sessionStorage.removeItem(STORAGE_KEY);
        }
      }
    } catch (e) {
      console.error('Error restoring voice order draft:', e);
      sessionStorage.removeItem(STORAGE_KEY);
    }
  };

  const clearDraft = () => {
    sessionStorage.removeItem(STORAGE_KEY);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      mediaRecorderRef.current = new MediaRecorder(stream);
      audioChunksRef.current = [];

      mediaRecorderRef.current.ondataavailable = (event) => {
        audioChunksRef.current.push(event.data);
      };

      mediaRecorderRef.current.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        setAudioBlob(audioBlob);
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorderRef.current.start();
      setIsRecording(true);
      setRecordingTime(0);

      // Start timer
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

      toast.success('Recording started... Speak clearly!');
    } catch (error) {
      console.error('Microphone access error:', error);
      toast.error('Failed to access microphone. Please allow microphone permissions.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);

      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      toast.success('Recording stopped. Processing...');
    }
  };

  const processAudio = async () => {
    if (!audioBlob) {
      toast.error('No audio recorded');
      return;
    }

    setProcessing(true);

    try {
      // Create FormData for file upload
      const formData = new FormData();
      formData.append('audio_file', audioBlob, 'voice_order.webm');

      const response = await postFormData('/ai/voice/extract-order', formData);
      const data = response.data || response;

      if (data.success) {
        setExtractedData(data);
        toast.success('Order details extracted successfully!');
      } else {
        toast.error(data.detail || 'Failed to process audio');
      }
    } catch (error) {
      console.error('Audio processing error:', error);
      toast.error('Failed to process audio. Please try again.');
    } finally {
      setProcessing(false);
    }
  };

  const createOrderFromData = () => {
    if (!extractedData?.extracted_data) {
      toast.error('No order data available');
      return;
    }

    clearDraft();

    navigate('/orders/new', {
      state: {
        voiceOrderData: extractedData.extracted_data,
        transcript: extractedData.transcription,
        firm_id: currentFirmId
      }
    });
  };

  const retake = () => {
    setAudioBlob(null);
    setExtractedData(null);
    setRecordingTime(0);
    clearDraft();
  };

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-900 pb-24 md:pb-0">
      {/* Header */}
      <div className="bg-[hsl(var(--success))] shadow-card-lg sticky top-0 z-10">
        <div className="p-3 md:p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/')}
                className="text-white hover:bg-white/15"
                title="Back to Dashboard"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div className="flex items-center gap-3">
                <div className="bg-white/15 p-2 rounded-xl">
                  <Mic className="h-5 w-5 md:h-6 md:w-6 text-white" />
                </div>
                <div>
                  <h1 className="text-lg md:text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    Voice Order Entry
                    <Star className="h-4 w-4 text-[#7A591D] dark:text-[#C89B4B] animate-pulse" />
                  </h1>
                  <p className="text-xs text-[hsl(var(--success))]">Speak in Gujarati, Hindi or English</p>
                </div>
              </div>
            </div>
          </div>
          <Badge className="bg-[hsl(var(--success))] text-white border-0 font-bold text-xs">
            ✨ AI-Powered
          </Badge>
        </div>
      </div>

      <div className="p-3 md:p-4 space-y-4 md:space-y-6 max-w-4xl mx-auto">
        {/* Recording Interface */}
        <Card className="p-6 md:p-8 bg-card border-2 border-stone-200 shadow-card-lg">
          <div className="text-center">
            <div className="mb-6">
              {isRecording ? (
                <div className="inline-flex flex-col items-center">
                  <div className="inline-flex items-center justify-center w-24 h-24 md:w-32 md:h-32 bg-destructive rounded-full animate-pulse shadow-card-lg mb-3">
                    <Mic className="h-12 w-12 md:h-16 md:w-16 text-white" />
                  </div>
                  <div className="text-2xl md:text-3xl font-bold text-destructive font-mono">
                    {formatTime(recordingTime)}
                  </div>
                </div>
              ) : audioBlob ? (
                <div className="inline-flex items-center justify-center w-24 h-24 md:w-32 md:h-32 bg-[hsl(var(--success))] rounded-full shadow-card-lg">
                  <CheckCircle2 className="h-12 w-12 md:h-16 md:w-16 text-white" />
                </div>
              ) : (
                <div className="inline-flex items-center justify-center w-24 h-24 md:w-32 md:h-32 bg-[hsl(var(--success))] rounded-full shadow-card-lg">
                  <Mic className="h-12 w-12 md:h-16 md:w-16 text-white" />
                </div>
              )}
            </div>

            <h2 className="text-xl md:text-2xl font-bold mb-2 text-[hsl(var(--success))]">
              {isRecording ? 'Recording...' : audioBlob ? 'Ready to Process' : 'Tap to Start Recording'}
            </h2>
            <p className="text-sm md:text-base text-[hsl(var(--success))] mb-6">
              {isRecording
                ? 'Speak clearly about the order details'
                : audioBlob
                ? 'Review and process your recording'
                : 'Speak naturally in your preferred language'}
            </p>

            {/* Action Buttons */}
            <div className="flex flex-col md:flex-row gap-3 justify-center">
              {!isRecording && !audioBlob && (
                <Button
                  size="lg"
                  onClick={startRecording}
                  className="bg-[hsl(var(--success))] text-white px-8 font-bold shadow-card-lg"
                >
                  <Mic className="h-5 w-5 mr-2" />
                  Start Recording
                </Button>
              )}

              {isRecording && (
                <Button
                  size="lg"
                  onClick={stopRecording}
                  className="bg-destructive text-white px-8 font-bold shadow-card-lg"
                >
                  <StopCircle className="h-5 w-5 mr-2" />
                  Stop Recording
                </Button>
              )}

              {audioBlob && !extractedData && (
                <>
                  <Button
                    size="lg"
                    onClick={processAudio}
                    disabled={processing}
                    className="bg-[hsl(var(--success))] text-white px-8 font-bold shadow-card-lg"
                  >
                    {processing ? (
                      <>
                        <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                        Processing...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-5 w-5 mr-2" />
                        Process Audio
                      </>
                    )}
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    onClick={retake}
                    className="border-stone-300 text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] font-semibold"
                  >
                    Retake
                  </Button>
                </>
              )}
            </div>
          </div>
        </Card>

        {/* Extracted Data Display */}
        {extractedData && (
          <Card className="p-4 md:p-6 bg-[hsl(var(--success)/0.08)] border-2 border-[hsl(var(--success)/0.3)] shadow-card-lg">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg md:text-xl font-bold text-[hsl(var(--success))] flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" />
                Extracted Order Details
              </h3>
              <Badge className="bg-[hsl(var(--success))] text-white border-0 shadow-md">
                {extractedData.confidence || '95'}% Confidence
              </Badge>
            </div>

            {/* Transcript */}
            {extractedData.transcription && (
              <div className="mb-4 p-3 bg-card rounded-lg">
                <p className="text-xs text-[hsl(var(--success))] mb-1 font-semibold">Transcript:</p>
                <p className="text-sm text-[hsl(var(--success))] italic">"{extractedData.transcription}"</p>
              </div>
            )}

            {/* Order Data */}
            {extractedData.extracted_data && (
              <div className="space-y-2 text-sm mb-4">
                <div className="grid grid-cols-2 gap-2">
                  {extractedData.extracted_data.customer_name && (
                    <>
                      <div className="text-[hsl(var(--success))]">Customer:</div>
                      <div className="font-semibold text-[hsl(var(--success))]">{extractedData.extracted_data.customer_name}</div>
                    </>
                  )}
                  {extractedData.extracted_data.phone && (
                    <>
                      <div className="text-[hsl(var(--success))]">Phone:</div>
                      <div className="font-semibold text-[hsl(var(--success))]">{extractedData.extracted_data.phone}</div>
                    </>
                  )}
                  {extractedData.extracted_data.items && extractedData.extracted_data.items[0] && (
                    <>
                      <div className="text-[hsl(var(--success))]">Item:</div>
                      <div className="font-semibold text-[hsl(var(--success))]">{extractedData.extracted_data.items[0].description}</div>
                      <div className="text-[hsl(var(--success))]">Weight:</div>
                      <div className="font-semibold text-[hsl(var(--success))]">{extractedData.extracted_data.items[0].weight_grams}g</div>
                      <div className="text-[hsl(var(--success))]">Purity:</div>
                      <div className="font-semibold text-[hsl(var(--success))]">{extractedData.extracted_data.items[0].purity}</div>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-col md:flex-row gap-2">
              <Button
                className="flex-1 bg-[hsl(var(--success))] text-white font-bold"
                onClick={createOrderFromData}
              >
                Create Order
              </Button>
              <Button
                variant="outline"
                className="flex-1 border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] font-semibold"
                onClick={retake}
              >
                Record Again
              </Button>
            </div>
          </Card>
        )}

        {/* Instructions */}
        <Card className="p-4 md:p-6 bg-muted border-2 border-border shadow-card-lg">
          <h3 className="font-bold mb-3 text-[#5C4A3F] dark:text-[#CBBBA9] flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5" />
            How it works:
          </h3>
          <ol className="list-decimal list-inside space-y-2 text-sm text-[#5C4A3F] dark:text-[#CBBBA9]">
            <li>Tap "Start Recording" and speak about the order</li>
            <li>Mention customer name, phone, item type, weight, purity</li>
            <li>AI will transcribe and extract order details automatically</li>
            <li>Review extracted data and create order</li>
          </ol>
        </Card>

        {/* Example Prompts */}
        <Card className="p-4 md:p-6 bg-card border-2 border-stone-200 shadow-card-lg">
          <h3 className="font-bold mb-3 text-[hsl(var(--success))]">Example voice inputs:</h3>
          <div className="space-y-2 text-sm">
            <div className="p-3 bg-muted rounded-lg border border-stone-200 text-[hsl(var(--success))]">
              <strong>Gujarati:</strong> "રમેશભાઈ પટેલ, 9876543210, હાર સેટ, 80 ગ્રામ, 22K"
            </div>
            <div className="p-3 bg-muted rounded-lg border border-stone-200 text-[hsl(var(--success))]">
              <strong>English:</strong> "Customer Ramesh Patel, phone 9876543210, necklace set 80 grams 22 karat gold"
            </div>
            <div className="p-3 bg-muted rounded-lg border border-stone-200 text-[hsl(var(--success))]">
              <strong>Hindi:</strong> "राजेश कुमार, नौ आठ सात छह पांच चार तीन दो एक शून्य, कंगन, साठ ग्राम, बाईस कैरेट"
            </div>
          </div>
        </Card>

        {/* Fallback */}
        <Button
          variant="outline"
          className="w-full border-stone-300 text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] font-semibold"
          onClick={() => navigate('/orders/new')}
        >
          Use Manual Entry Instead
        </Button>
      </div>
    </div>
  );
};

export default VoiceOrderEntry;
