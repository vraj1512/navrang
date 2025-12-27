# 🧪 AI Services Testing Guide

Complete testing guide for Phase 13 (Voice) and Phase 14 (Vision) AI endpoints.

## 📋 Pre-requisites

### 1. Set Up API Keys

Edit `/backend/.env`:

```bash
# For Testing: Use OpenAI (easier setup)
AI_VOICE_PROVIDER=openai
AI_VISION_PROVIDER=openai
OPENAI_API_KEY=sk-proj-your-key-here

# Optional: Google Cloud for comparison
GOOGLE_API_KEY=your-google-api-key
```

### 2. Install Dependencies

```bash
cd backend
pip install -r requirements.txt
```

### 3. Start Backend Server

```bash
cd backend
uvicorn server:app --reload
```

Server will start at: http://localhost:8000

---

## 🧪 TEST 1: Check AI Configuration

**Endpoint:** `GET /api/ai/config`

**Test:**
```bash
curl http://localhost:8000/api/ai/config
```

**Expected Response:**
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

**✅ Pass Criteria:**
- Returns 200 OK
- Shows `openai_configured: true`
- Lists supported languages

---

## 🧪 TEST 2: Voice Transcription (Gujarati)

**Endpoint:** `POST /api/ai/voice/transcribe`

**Test:**
Create a test audio file or use online TTS to generate Gujarati audio:
> "નમસ્તે રાકેશ પટેલ માટે 22 કેરેટ સોનાનું મંગળસૂત્ર"

```bash
curl -X POST http://localhost:8000/api/ai/voice/transcribe \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "audio=@test_gujarati.mp3" \
  -F "language=gujarati"
```

**Expected Response:**
```json
{
  "transcription": "નમસ્તે રાકેશ પટેલ માટે 22 કેરેટ સોનાનું મંગળસૂત્ર",
  "language": "gujarati",
  "provider": "openai",
  "duration_seconds": 5.2
}
```

**✅ Pass Criteria:**
- Returns 200 OK
- Transcription matches input speech
- Provider is "openai" or "google"
- Duration is accurate

---

## 🧪 TEST 3: Full Voice Order Extraction

**Endpoint:** `POST /api/ai/voice/extract-order`

**Test:**
Create audio with full order details:
> "રાકેશ પટેલ માટે, ફોન નંબર 98765 43210, 22 કેરેટ સોનાનું 50 ગ્રામ મંગળસૂત્ર, 15 જાન્યુઆરી સુધીમાં"

```bash
curl -X POST http://localhost:8000/api/ai/voice/extract-order \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "audio=@test_full_order.mp3" \
  -F "language=gujarati"
```

**Expected Response:**
```json
{
  "transcription": "રાકેશ પટેલ માટે...",
  "transcription_provider": "openai",
  "duration_seconds": 12.5,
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
    "special_instructions": null,
    "confidence": 0.92
  }
}
```

**✅ Pass Criteria:**
- Returns 200 OK
- Extracts customer name correctly
- Extracts phone number (10 digits)
- Identifies item type as "mangalsutra"
- Extracts weight (50 grams)
- Extracts purity (22K)
- Parses delivery date in YYYY-MM-DD format
- Confidence > 0.7

---

## 🧪 TEST 4: Scan Handwritten Order Form

**Endpoint:** `POST /api/ai/vision/scan-order-form`

**Test:**
Create a handwritten order form image with:
- Customer name in Gujarati
- Phone number
- Item details
- Delivery date

```bash
curl -X POST http://localhost:8000/api/ai/vision/scan-order-form \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "image=@handwritten_form.jpg"
```

**Expected Response:**
```json
{
  "customer_name": "પ્રિયા શાહ",
  "customer_phone": "9988776655",
  "customer_address": "123 મુખ્ય રસ્તો, જૂનાગઢ",
  "items": [
    {
      "item_type": "necklace",
      "purity": "22K",
      "estimated_weight_grams": 35.0,
      "description": "Traditional design with pendant",
      "quantity": 1
    }
  ],
  "delivery_date": "2025-01-20",
  "special_instructions": "Urgent order",
  "advance_paid": 25000.0,
  "confidence": 0.87,
  "form_language": "gujarati",
  "provider": "openai"
}
```

**✅ Pass Criteria:**
- Returns 200 OK
- Reads Gujarati text correctly
- Extracts all customer details
- Identifies items with specs
- Parses dates correctly
- Extracts advance payment amount
- Confidence > 0.7

---

## 🧪 TEST 5: Detect Jewelry from Photo

**Endpoint:** `POST /api/ai/vision/detect-jewelry`

**Test:**
Upload a photo of gold jewelry (e.g., ring, necklace, mangalsutra):

```bash
curl -X POST http://localhost:8000/api/ai/vision/detect-jewelry \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "image=@gold_mangalsutra.jpg"
```

**Expected Response:**
```json
{
  "item_type": "mangalsutra",
  "estimated_weight_grams": 45.0,
  "description": "Traditional South Indian style mangalsutra with black beads, dual-chain design with gold pendant",
  "purity_estimate": "22K",
  "design_style": "Traditional",
  "has_stones": false,
  "stone_type_guess": null,
  "suitable_occasions": ["Wedding", "Religious ceremonies"],
  "confidence": 0.85,
  "provider": "openai"
}
```

**✅ Pass Criteria:**
- Returns 200 OK
- Correctly identifies jewelry type
- Estimates weight reasonably
- Classifies design style
- Detects stones if present
- Provides detailed description
- Confidence > 0.6

---

## 🧪 TEST 6: Extract Text from Image (OCR)

**Endpoint:** `POST /api/ai/vision/extract-text`

**Test:**
Upload an image with printed or handwritten text:

```bash
curl -X POST http://localhost:8000/api/ai/vision/extract-text \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "image=@text_image.jpg"
```

**Expected Response:**
```json
{
  "text": "રાકેશ પટેલ\n9876543210\n123 મુખ્ય રસ્તો, જૂનાગઢ",
  "provider": "openai"
}
```

**✅ Pass Criteria:**
- Returns 200 OK
- Extracts all visible text
- Preserves line breaks
- Handles Gujarati/Hindi/English

---

## 🧪 TEST 7: Provider Switching

**Test OpenAI:**
```bash
curl -X POST http://localhost:8000/api/ai/voice/transcribe \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "audio=@test.mp3" \
  -F "language=gujarati" \
  -F "provider=openai"
```

**Test Google:**
```bash
curl -X POST http://localhost:8000/api/ai/voice/transcribe \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "audio=@test.mp3" \
  -F "language=gujarati" \
  -F "provider=google"
```

**✅ Pass Criteria:**
- Both providers work
- Response includes `"provider": "openai"` or `"provider": "google"`
- Results are reasonably accurate

---

## 🧪 TEST 8: Error Handling

### Test 8.1: File Too Large
```bash
# Create a 30MB file (exceeds 25MB limit)
dd if=/dev/zero of=large_audio.mp3 bs=1M count=30

curl -X POST http://localhost:8000/api/ai/voice/transcribe \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "audio=@large_audio.mp3" \
  -F "language=gujarati"
```

**Expected:** HTTP 400 - "Audio file too large. Max size: 25MB"

### Test 8.2: Invalid File Format
```bash
curl -X POST http://localhost:8000/api/ai/voice/transcribe \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "audio=@test.txt" \
  -F "language=gujarati"
```

**Expected:** Processes but may return poor transcription

### Test 8.3: No API Key Configured
Edit `.env` and remove `OPENAI_API_KEY`, then restart server.

```bash
curl http://localhost:8000/api/ai/config
```

**Expected:**
```json
{
  "openai_configured": false,
  "google_configured": false
}
```

Request to transcribe should return:
```json
{
  "detail": "No AI voice provider configured. Set OPENAI_API_KEY or GOOGLE_APPLICATION_CREDENTIALS"
}
```

---

## 🧪 TEST 9: Frontend Integration

### 9.1 Start Frontend
```bash
cd frontend
npm start
```

### 9.2 Test Voice Recorder
1. Go to http://localhost:3000/orders/create
2. Click "AI Smart Order Entry" to expand panel
3. Select Language: Gujarati
4. Click "Start Voice Recording"
5. Allow microphone access
6. Speak: "રાકેશ પટેલ, 9876543210, 22K નું 50 ગ્રામ મંગળસૂત્ર"
7. Click "Stop & Process"
8. Wait for AI processing
9. Verify customer fields are auto-filled
10. Verify items are added
11. Check Step 2 for auto-added items

### 9.3 Test Form Scanner
1. In AI panel, switch to "Scan Form" tab
2. Upload a handwritten order form image
3. Wait for AI processing
4. Verify extracted data appears
5. Verify form fields are auto-filled
6. Check customer and item details

### 9.4 Test Jewelry Detection
1. In AI panel, switch to "Detect Jewelry" tab
2. Upload a jewelry photo
3. Wait for AI processing
4. Verify detected jewelry specs
5. Go to Step 2 (Add Items)
6. Verify current item fields are pre-filled with detected data

---

## 📊 Performance Benchmarks

### Expected Response Times:

| Endpoint | Expected Time | Notes |
|----------|---------------|-------|
| Voice Transcription (10s audio) | 2-5 seconds | Depends on provider |
| Voice Order Extraction | 3-8 seconds | Includes transcription + extraction |
| Scan Order Form | 4-10 seconds | Depends on image size and complexity |
| Detect Jewelry | 3-8 seconds | Depends on image quality |
| Extract Text | 2-5 seconds | Simple OCR |

### Cost Estimates (per request):

**OpenAI:**
- Voice (10s audio): ~$0.001
- Vision (order form): ~$0.01
- Vision (jewelry): ~$0.01

**Google:**
- Voice (10s audio): ~$0.004
- Vision: ~$0.002

---

## 🐛 Troubleshooting

### Issue: "No AI provider configured"
**Fix:** Set `OPENAI_API_KEY` or Google credentials in `.env`

### Issue: "Transcription is gibberish"
**Fix:** Ensure language parameter matches audio language

### Issue: "Low confidence scores"
**Fix:**
- Use better audio quality (less background noise)
- Use better image quality (good lighting, no blur)
- Speak clearly at normal pace

### Issue: "Items not extracted correctly"
**Fix:**
- Be more specific in voice input
- Mention all key details (type, weight, purity)
- For scans, ensure handwriting is clear

### Issue: "Frontend not connecting to backend"
**Fix:**
- Check `REACT_APP_BACKEND_URL` in frontend `.env`
- Verify backend is running on port 8000
- Check CORS settings in backend

---

## ✅ Complete Test Checklist

- [ ] Backend server running
- [ ] API keys configured
- [ ] Test 1: AI config check - PASSED
- [ ] Test 2: Voice transcription - PASSED
- [ ] Test 3: Voice order extraction - PASSED
- [ ] Test 4: Scan order form - PASSED
- [ ] Test 5: Detect jewelry - PASSED
- [ ] Test 6: Extract text OCR - PASSED
- [ ] Test 7: Provider switching - PASSED
- [ ] Test 8: Error handling - PASSED
- [ ] Test 9: Frontend integration - PASSED
- [ ] Performance benchmarks met
- [ ] All endpoints return 200 OK
- [ ] Data extraction accuracy > 70%
- [ ] Frontend auto-fill working

---

## 📝 Sample Test Data

### Sample Gujarati Voice Script:
```
નમસ્તે. રાકેશ પટેલ માટે ઓર્ડર લેવાનો છે.
ફોન નંબર 98765 43210.
22 કેરેટ સોનાનું 50 ગ્રામ મંગળસૂત્ર બનાવવાનું છે.
15 જાન્યુઆરી સુધીમાં તૈયાર કરવાનું.
મેટ ફિનિશ જોઈએ છે.
```

### Sample Hindi Voice Script:
```
नमस्ते। प्रिया शर्मा के लिए ऑर्डर।
फोन नंबर 98876 65544।
22 कैरेट सोने की 35 ग्राम हार बनानी है।
20 जनवरी तक तैयार करें।
```

### Sample English Voice Script:
```
Hello, this is an order for Rakesh Patel.
Phone number nine eight seven six five four three two one zero.
Make a 22 karat gold mangalsutra weighing 50 grams.
Delivery by January 15th.
Matte finish required.
```

---

## 🎯 Success Criteria

**Phase 13 & 14 are considered COMPLETE when:**

✅ All 6 AI endpoints functional
✅ Voice transcription works for Gujarati, Hindi, English
✅ Order data extraction from voice > 70% accuracy
✅ Form scanning works for handwritten Gujarati text
✅ Jewelry detection identifies type and estimates weight
✅ Frontend components integrated and functional
✅ Auto-fill works seamlessly
✅ Provider switching works (OpenAI ↔ Google)
✅ Error handling graceful
✅ Performance meets benchmarks

---

**Testing completed on:** ________________
**Tested by:** ________________
**Results:** ✅ PASS / ❌ FAIL
**Notes:** ________________
