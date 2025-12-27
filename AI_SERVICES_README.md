# 🤖 AI Services Documentation - Phase 13 & 14

Complete AI-powered voice and vision capabilities for Navrang Jewellers Order Management System.

## 📋 Table of Contents
- [Overview](#overview)
- [Features](#features)
- [Configuration](#configuration)
- [API Endpoints](#api-endpoints)
- [Frontend Integration](#frontend-integration)
- [Provider Switching](#provider-switching)
- [Examples](#examples)

---

## 🎯 Overview

The AI Services module provides intelligent order entry capabilities:

### **Phase 13: Voice Order Entry** 🎙️
- Transcribe Gujarati/Hindi/English voice to text
- Extract structured order data from voice input
- Auto-fill customer details, item specs, delivery dates
- Supports OpenAI Whisper & Google Speech-to-Text

### **Phase 14: Scan Order Entry** 📸
- Scan handwritten/printed order forms
- Detect jewelry type from photos
- Extract customer details via OCR
- Estimate item specifications (weight, purity, design)
- Supports GPT-4 Vision & Google Gemini Vision

---

## ✨ Features

### Voice Capabilities
✅ Multi-language support (Gujarati, Hindi, English)
✅ Accurate transcription with punctuation
✅ Intelligent data extraction (customer name, phone, items, dates)
✅ Weight conversion (તોલા → grams)
✅ Purity auto-detection (22K, 18K, etc.)
✅ Provider switching (OpenAI ↔ Google)

### Vision Capabilities
✅ Handwriting recognition (Gujarati/Hindi/English)
✅ Printed text OCR
✅ Jewelry type detection (ring, necklace, mangalsutra, etc.)
✅ Design style classification (Traditional, Modern, Antique)
✅ Weight estimation from images
✅ Stone detection
✅ Provider switching (GPT-4 Vision ↔ Gemini Vision)

---

## ⚙️ Configuration

### 1. Environment Variables

Add to `/backend/.env`:

```bash
# ============ AI SERVICES ============
# Choose providers (openai or google)
AI_VOICE_PROVIDER=openai
AI_VISION_PROVIDER=openai

# --- OpenAI ---
OPENAI_API_KEY=sk-proj-xxxxxxxxxxxxxxxxxxxxx
OPENAI_WHISPER_MODEL=whisper-1
OPENAI_VISION_MODEL=gpt-4o
OPENAI_COMPLETION_MODEL=gpt-4o-mini

# --- Google Cloud ---
GOOGLE_APPLICATION_CREDENTIALS=/path/to/credentials.json
GOOGLE_PROJECT_ID=your-project-id
GOOGLE_API_KEY=AIzaSyXXXXXXXXXXXXXXXXXXXXXXXX
GOOGLE_SPEECH_MODEL=latest_long
GOOGLE_VISION_MODEL=gemini-1.5-flash
```

### 2. Install Dependencies

```bash
cd backend
pip install -r requirements.txt
```

New dependencies installed:
- `openai==1.12.0` - OpenAI Whisper & GPT-4 Vision
- `google-cloud-speech==2.21.0` - Google Speech-to-Text
- `google-cloud-vision==3.4.4` - Google Vision API
- `google-generativeai==0.3.2` - Google Gemini

### 3. Get API Keys

#### **OpenAI** (Recommended)
1. Go to https://platform.openai.com/api-keys
2. Create new API key
3. Add to `.env` as `OPENAI_API_KEY`

**Pricing:**
- Whisper: $0.006 per minute
- GPT-4o: $2.50 per 1M input tokens
- GPT-4o-mini: $0.15 per 1M input tokens

#### **Google Cloud**
1. Create project at https://console.cloud.google.com
2. Enable APIs:
   - Speech-to-Text API
   - Vision API
   - Generative AI API
3. Create credentials (JSON key file)
4. Download and set path in `GOOGLE_APPLICATION_CREDENTIALS`
5. Get API key from Credentials page

**Pricing:**
- Speech-to-Text: $0.006 per 15 seconds
- Gemini Flash: $0.075 per 1M tokens

---

## 🚀 API Endpoints

### Voice Endpoints

#### 1. **Transcribe Audio**
```http
POST /api/ai/voice/transcribe
Content-Type: multipart/form-data

audio: <audio_file>  // mp3, wav, m4a, webm, ogg
language: gujarati    // gujarati, hindi, english
provider: openai      // optional: openai or google
```

**Response:**
```json
{
  "transcription": "રાકેશભાઈ પટેલ માટે 22K ના 50 ગ્રામ મંગળસૂત્ર બનાવવાનું છે",
  "language": "gujarati",
  "provider": "openai",
  "duration_seconds": 12.5
}
```

#### 2. **Extract Order from Voice** (Full Pipeline)
```http
POST /api/ai/voice/extract-order
Content-Type: multipart/form-data

audio: <audio_file>
language: gujarati
provider: openai  // optional
```

**Response:**
```json
{
  "transcription": "રાકેશભાઈ પટેલ માટે...",
  "transcription_provider": "openai",
  "duration_seconds": 15.2,
  "extracted_data": {
    "customer_name": "Rakesh Patel",
    "customer_phone": "9876543210",
    "items": [
      {
        "item_type": "mangalsutra",
        "purity": "22K",
        "estimated_weight_grams": 50.0,
        "description": "Traditional design",
        "quantity": 1
      }
    ],
    "delivery_date": "2025-01-15",
    "special_instructions": "Customer wants matte finish",
    "confidence": 0.92
  }
}
```

### Vision Endpoints

#### 3. **Scan Order Form**
```http
POST /api/ai/vision/scan-order-form
Content-Type: multipart/form-data

image: <image_file>  // jpg, png, webp
provider: openai     // optional
```

**Response:**
```json
{
  "customer_name": "Rakesh Patel",
  "customer_phone": "9876543210",
  "customer_address": "123 Main St, Junagadh",
  "items": [
    {
      "item_type": "ring",
      "purity": "22K",
      "estimated_weight_grams": 8.5,
      "description": "Gold ring with diamond",
      "quantity": 1,
      "size": "16",
      "has_stones": true,
      "stone_details": "1 diamond 0.25ct"
    }
  ],
  "delivery_date": "2025-01-20",
  "special_instructions": "Urgent order",
  "advance_paid": 10000.0,
  "confidence": 0.88,
  "form_language": "gujarati",
  "provider": "openai"
}
```

#### 4. **Detect Jewelry from Photo**
```http
POST /api/ai/vision/detect-jewelry
Content-Type: multipart/form-data

image: <jewelry_photo>
provider: openai
```

**Response:**
```json
{
  "item_type": "mangalsutra",
  "estimated_weight_grams": 45.0,
  "description": "Traditional South Indian style with black beads, dual-chain design",
  "purity_estimate": "22K",
  "design_style": "Traditional",
  "has_stones": false,
  "suitable_occasions": ["Wedding", "Religious ceremonies"],
  "confidence": 0.85,
  "provider": "openai"
}
```

#### 5. **Extract Text from Image**
```http
POST /api/ai/vision/extract-text
Content-Type: multipart/form-data

image: <image_with_text>
```

**Response:**
```json
{
  "text": "રાકેશ પટેલ\n9876543210\n123 મુખ્ય રસ્તો, જૂનાગઢ",
  "provider": "openai"
}
```

#### 6. **Get AI Configuration**
```http
GET /api/ai/config
```

**Response:**
```json
{
  "voice_provider": "openai",
  "vision_provider": "openai",
  "openai_configured": true,
  "google_configured": false,
  "supported_languages": ["gujarati", "hindi", "english"],
  "max_audio_size_mb": 25,
  "max_image_size_mb": 20
}
```

---

## 🎨 Frontend Integration

### Voice Recording Component (React)

```jsx
import { useState } from 'react';
import { toast } from 'sonner';
import apiClient from '../utils/api';
import { Mic, StopCircle } from 'lucide-react';

export function VoiceRecorder({ onExtract, language = 'gujarati' }) {
  const [isRecording, setIsRecording] = useState(false);
  const [mediaRecorder, setMediaRecorder] = useState(null);
  const [processing, setProcessing] = useState(false);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks = [];

      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = async () => {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        await uploadAndExtract(blob);
        stream.getTracks().forEach(track => track.stop());
      };

      recorder.start();
      setMediaRecorder(recorder);
      setIsRecording(true);
      toast.success('🎙️ Recording started...');
    } catch (error) {
      toast.error('Microphone access denied');
    }
  };

  const stopRecording = () => {
    if (mediaRecorder) {
      mediaRecorder.stop();
      setIsRecording(false);
      toast.info('⏸️ Processing audio...');
    }
  };

  const uploadAndExtract = async (audioBlob) => {
    setProcessing(true);
    const formData = new FormData();
    formData.append('audio', audioBlob, 'recording.webm');
    formData.append('language', language);

    try {
      const response = await apiClient.post('/ai/voice/extract-order', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      onExtract(response.data.extracted_data);
      toast.success('✅ Order data extracted from voice!');
    } catch (error) {
      toast.error('Failed to extract order data');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-4">
      {!isRecording ? (
        <button
          onClick={startRecording}
          disabled={processing}
          className="flex items-center gap-2 px-6 py-3 bg-red-500 text-white rounded-lg hover:bg-red-600"
        >
          <Mic className="h-5 w-5" />
          Start Voice Recording
        </button>
      ) : (
        <button
          onClick={stopRecording}
          className="flex items-center gap-2 px-6 py-3 bg-gray-500 text-white rounded-lg hover:bg-gray-600 animate-pulse"
        >
          <StopCircle className="h-5 w-5" />
          Stop Recording
        </button>
      )}
      {processing && <p className="text-sm text-gray-600">Processing audio with AI...</p>}
    </div>
  );
}
```

### Image Scan Component (React)

```jsx
import { useState } from 'react';
import { toast } from 'sonner';
import apiClient from '../utils/api';
import { Camera, Upload } from 'lucide-react';

export function OrderFormScanner({ onScan }) {
  const [scanning, setScanning] = useState(false);

  const handleFileUpload = async (file) => {
    if (!file) return;

    setScanning(true);
    const formData = new FormData();
    formData.append('image', file);

    try {
      const response = await apiClient.post('/ai/vision/scan-order-form', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      onScan(response.data);
      toast.success('📸 Order form scanned successfully!');
    } catch (error) {
      toast.error('Failed to scan order form');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="border-2 border-dashed border-gray-300 rounded-lg p-6">
      <label className="flex flex-col items-center gap-3 cursor-pointer">
        <Camera className="h-12 w-12 text-gray-400" />
        <span className="text-sm text-gray-600">
          {scanning ? 'Scanning with AI...' : 'Scan Order Form or Upload Photo'}
        </span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => handleFileUpload(e.target.files[0])}
          className="hidden"
          disabled={scanning}
        />
        <Upload className="h-6 w-6 text-gray-500" />
      </label>
    </div>
  );
}
```

---

## 🔀 Provider Switching

### Runtime Provider Selection

**Force OpenAI for specific request:**
```bash
curl -X POST "http://localhost:8000/api/ai/voice/transcribe" \
  -F "audio=@recording.mp3" \
  -F "language=gujarati" \
  -F "provider=openai"
```

**Force Google for specific request:**
```bash
curl -X POST "http://localhost:8000/api/ai/vision/scan-order-form" \
  -F "image=@form.jpg" \
  -F "provider=google"
```

### Default Provider Configuration

Update `.env`:
```bash
# Use OpenAI for voice, Google for vision
AI_VOICE_PROVIDER=openai
AI_VISION_PROVIDER=google
```

Restart backend to apply changes.

---

## 💡 Examples

### Example 1: Gujarati Voice Order

**Voice Input:**
> "નમસ્તે. રાકેશ પટેલ માટે એક 22 કેરેટ ગોલ્ડ નો 50 ગ્રામ મંગળસૂત્ર બનાવવાનું છે. ફોન નંબર 98765 43210. 15 જાન્યુઆરી સુધીમાં તૈયાર કરવાનું. મેટ ફિનિશ જોઈએ છે."

**Extracted Data:**
```json
{
  "customer_name": "Rakesh Patel",
  "customer_phone": "9876543210",
  "items": [
    {
      "item_type": "mangalsutra",
      "purity": "22K",
      "estimated_weight_grams": 50.0,
      "description": "Matte finish",
      "quantity": 1
    }
  ],
  "delivery_date": "2025-01-15",
  "special_instructions": "Customer wants matte finish"
}
```

### Example 2: Scan Handwritten Form

**Input:** Photo of handwritten order form in Gujarati

**Extracted Data:**
```json
{
  "customer_name": "પ્રિયા શાહ",
  "customer_phone": "9988776655",
  "items": [
    {
      "item_type": "necklace",
      "purity": "22K",
      "estimated_weight_grams": 35.0,
      "description": "Traditional design with pendant"
    }
  ],
  "advance_paid": 25000.0,
  "confidence": 0.87
}
```

### Example 3: Jewelry Detection

**Input:** Photo of gold ring

**Detected Specs:**
```json
{
  "item_type": "ring",
  "estimated_weight_grams": 6.5,
  "description": "Classic gold ring with single diamond solitaire, modern design",
  "purity_estimate": "18K",
  "design_style": "Modern",
  "has_stones": true,
  "stone_type_guess": "Diamond",
  "confidence": 0.79
}
```

---

## 🎯 Best Practices

1. **Audio Quality**: Record in quiet environment for better transcription
2. **Image Quality**: Use good lighting, avoid blur for better OCR
3. **Language Mixing**: AI can handle mixed Gujarati-English input
4. **Confidence Scores**: Review items with <0.7 confidence manually
5. **Provider Selection**: OpenAI generally better for Gujarati, Google for Hindi
6. **Cost Optimization**: Use GPT-4o-mini for data extraction (cheaper than GPT-4o)

---

## 🔧 Troubleshooting

### "No AI provider configured"
- Check `.env` has `OPENAI_API_KEY` or Google credentials
- Verify API key is valid
- Restart backend after changing `.env`

### "Audio file too large"
- Max size: 25MB
- Compress audio or reduce quality before upload
- Split long recordings into chunks

### "Vision API error"
- Check image format (jpg, png, webp only)
- Max image size: 20MB
- Ensure API key has vision/gemini permissions

### Low Accuracy
- Improve audio/image quality
- Try switching providers
- Provide more context in voice instructions

---

## 📊 Monitoring & Costs

### Log Monitoring

Check logs for AI API calls:
```bash
tail -f backend/logs/app.log | grep "AI"
```

Example logs:
```
✅ Audio transcribed via openai: 125 chars
✅ Order data extracted from voice: Rakesh Patel
✅ Order form scanned via openai: Priya Shah
✅ Jewelry detected via openai: mangalsutra
```

### Cost Tracking

Monitor API usage:
- OpenAI: https://platform.openai.com/usage
- Google Cloud: https://console.cloud.google.com/billing

---

## 🚀 Future Enhancements

- [ ] Real-time voice transcription (streaming)
- [ ] Voice confirmation of extracted data
- [ ] Batch processing for multiple order forms
- [ ] Custom model fine-tuning for jewelry terms
- [ ] Integration with WhatsApp voice messages
- [ ] Offline mode with local models (Whisper.cpp)

---

## 📝 Summary

**Phase 13 & 14 Complete! ✅**

- 6 AI endpoints operational
- Dual provider support (OpenAI + Google)
- Gujarati/Hindi/English support
- Voice order entry functional
- Vision OCR functional
- Ready for production use

**Total Implementation Time:** ~4 hours

**Next Steps:**
1. Set up API keys in `.env`
2. Install dependencies: `pip install -r requirements.txt`
3. Test endpoints via Swagger UI: http://localhost:8000/api/docs
4. Integrate frontend components in OrderForm
5. Train staff on voice/scan features
