import React, { useState, useRef } from 'react';
import { toast } from 'sonner';
import apiClient from '../../utils/api';
import { Camera, Upload, Scan, Loader2, Image as ImageIcon, FileImage } from 'lucide-react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';

/**
 * 📸 ORDER SCANNER - Phase 14 AI Vision Order Entry
 *
 * Scans order forms and jewelry photos using AI (GPT-4 Vision or Google Gemini)
 *
 * Features:
 * - Scan handwritten/printed order forms
 * - Detect jewelry type from photos
 * - OCR for customer details
 * - Item specification extraction
 * - Auto-fill order form with scanned data
 */
export default function OrderScanner({ onScan, onJewelryDetect }) {
  const [scanningForm, setScanningForm] = useState(false);
  const [detectingJewelry, setDetectingJewelry] = useState(false);
  const [scannedData, setScannedData] = useState(null);
  const [jewelryData, setJewelryData] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);

  const formInputRef = useRef(null);
  const jewelryInputRef = useRef(null);

  // Scan order form
  const handleFormScan = async (file) => {
    if (!file) return;

    // Validate file
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      toast.error('Invalid file type', {
        description: 'Please upload JPG, PNG, or WebP image'
      });
      return;
    }

    const fileSizeMB = file.size / (1024 * 1024);
    if (fileSizeMB > 20) {
      toast.error('File too large', {
        description: 'Maximum file size is 20MB'
      });
      return;
    }

    // Show preview
    const reader = new FileReader();
    reader.onload = (e) => setPreviewImage(e.target.result);
    reader.readAsDataURL(file);

    // Compress before upload: camera photos are 3-8MB and slow to send on
    // shop Wi-Fi; the AI only needs a readable 1600px image.
    let uploadFile = file;
    try {
      const { default: imageCompression } = await import('browser-image-compression');
      uploadFile = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 1600,
        useWebWorker: true,
        quality: 0.85,
        preserveExif: false,
      });
    } catch (err) {
      console.warn('Scan image compression failed, sending original:', err);
    }

    setScanningForm(true);

    const formData = new FormData();
    formData.append('image', uploadFile);

    try {
      const response = await apiClient.post('/ai/vision/scan-order-form', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      setScannedData(response.data);

      const confidence = response.data.confidence || 0;
      toast.success('📸 Order form scanned successfully!', {
        description: `Confidence: ${(confidence * 100).toFixed(0)}% | Provider: ${response.data.provider}`
      });

      // Pass scanned data to parent component
      if (onScan) {
        onScan(response.data);
      }

    } catch (error) {
      console.error('Form scan error:', error);
      toast.error('Failed to scan order form', {
        description: error.response?.data?.detail || 'AI processing failed'
      });
    } finally {
      setScanningForm(false);
    }
  };

  // Detect jewelry from photo
  const handleJewelryDetection = async (file) => {
    if (!file) return;

    // Validate file
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      toast.error('Invalid file type', {
        description: 'Please upload JPG, PNG, or WebP image'
      });
      return;
    }

    const fileSizeMB = file.size / (1024 * 1024);
    if (fileSizeMB > 20) {
      toast.error('File too large', {
        description: 'Maximum file size is 20MB'
      });
      return;
    }

    // Show preview
    const reader = new FileReader();
    reader.onload = (e) => setPreviewImage(e.target.result);
    reader.readAsDataURL(file);

    setDetectingJewelry(true);

    const formData = new FormData();
    formData.append('image', file);

    try {
      const response = await apiClient.post('/ai/vision/detect-jewelry', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      setJewelryData(response.data);

      const confidence = response.data.confidence || 0;
      toast.success('✨ Jewelry detected from photo!', {
        description: `Type: ${response.data.item_type} | Confidence: ${(confidence * 100).toFixed(0)}%`
      });

      // Pass jewelry data to parent component
      if (onJewelryDetect) {
        onJewelryDetect(response.data);
      }

    } catch (error) {
      console.error('Jewelry detection error:', error);
      toast.error('Failed to detect jewelry', {
        description: error.response?.data?.detail || 'AI processing failed'
      });
    } finally {
      setDetectingJewelry(false);
    }
  };

  return (
    <Card className="p-6 bg-gradient-to-br from-blue-50 to-cyan-50 border-2 border-blue-300">
      <div className="flex flex-col gap-4">
        {/* Header */}
        <div className="text-center">
          <h3 className="text-lg font-bold text-blue-900 flex items-center justify-center gap-2">
            <Camera className="h-5 w-5" />
            AI Vision Scanner
          </h3>
          <p className="text-xs text-blue-700 mt-1">
            Scan order forms or detect jewelry from photos
          </p>
        </div>

        {/* Tabs for different scan types */}
        <Tabs defaultValue="form" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="form" className="flex items-center gap-2">
              <FileImage className="h-4 w-4" />
              Scan Form
            </TabsTrigger>
            <TabsTrigger value="jewelry" className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4" />
              Detect Jewelry
            </TabsTrigger>
          </TabsList>

          {/* Scan Order Form Tab */}
          <TabsContent value="form" className="space-y-4">
            <div className="border-2 border-dashed border-blue-300 rounded-lg p-8 bg-white hover:bg-blue-50 transition-colors">
              <label className="flex flex-col items-center gap-3 cursor-pointer">
                <Camera className="h-16 w-16 text-blue-400" />
                <span className="text-sm text-blue-700 font-semibold text-center">
                  {scanningForm ? 'Scanning with AI...' : 'Scan Handwritten or Printed Order Form'}
                </span>
                <p className="text-xs text-gray-600 text-center">
                  AI will extract customer details, items, and delivery dates
                </p>
                <input
                  ref={formInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => handleFormScan(e.target.files[0])}
                  className="hidden"
                  disabled={scanningForm}
                />
                <Button
                  type="button"
                  onClick={() => formInputRef.current?.click()}
                  disabled={scanningForm}
                  className="flex items-center gap-2 bg-gradient-to-r from-blue-500 to-cyan-600 text-white hover:from-blue-600 hover:to-cyan-700"
                >
                  {scanningForm ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Scanning...
                    </>
                  ) : (
                    <>
                      <Upload className="h-5 w-5" />
                      Upload or Capture Photo
                    </>
                  )}
                </Button>
              </label>
            </div>

            {/* Scanned Data Display */}
            {scannedData && (
              <div className="p-4 bg-white rounded-lg border-2 border-blue-300 space-y-3">
                <p className="text-sm font-bold text-blue-900 flex items-center gap-2">
                  <Scan className="h-4 w-4" />
                  Scanned Order Data:
                </p>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  {scannedData.customer_name && (
                    <div>
                      <span className="text-gray-600">Customer:</span>
                      <p className="font-semibold text-gray-900">{scannedData.customer_name}</p>
                    </div>
                  )}
                  {scannedData.customer_phone && (
                    <div>
                      <span className="text-gray-600">Phone:</span>
                      <p className="font-semibold text-gray-900">{scannedData.customer_phone}</p>
                    </div>
                  )}
                  {scannedData.delivery_date && (
                    <div>
                      <span className="text-gray-600">Delivery:</span>
                      <p className="font-semibold text-gray-900">{scannedData.delivery_date}</p>
                    </div>
                  )}
                  {scannedData.advance_paid && (
                    <div>
                      <span className="text-gray-600">Advance:</span>
                      <p className="font-semibold text-gray-900">₹{scannedData.advance_paid}</p>
                    </div>
                  )}
                </div>
                {scannedData.items && scannedData.items.length > 0 && (
                  <div>
                    <span className="text-xs text-gray-600">Items ({scannedData.items.length}):</span>
                    <div className="mt-2 space-y-2">
                      {scannedData.items.map((item, idx) => (
                        <div key={idx} className="p-2 bg-blue-50 rounded border border-blue-200">
                          <p className="text-xs font-semibold text-blue-900">
                            {item.item_type} - {item.purity}
                          </p>
                          <p className="text-xs text-gray-700">
                            {item.estimated_weight_grams}g | {item.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="text-xs text-gray-500 flex items-center justify-between pt-2 border-t">
                  <span>Confidence: {((scannedData.confidence || 0) * 100).toFixed(0)}%</span>
                  <span>Language: {scannedData.form_language}</span>
                </div>
              </div>
            )}
          </TabsContent>

          {/* Detect Jewelry Tab */}
          <TabsContent value="jewelry" className="space-y-4">
            <div className="border-2 border-dashed border-cyan-300 rounded-lg p-8 bg-white hover:bg-cyan-50 transition-colors">
              <label className="flex flex-col items-center gap-3 cursor-pointer">
                <ImageIcon className="h-16 w-16 text-cyan-400" />
                <span className="text-sm text-cyan-700 font-semibold text-center">
                  {detectingJewelry ? 'Detecting with AI...' : 'Upload Jewelry Photo for AI Detection'}
                </span>
                <p className="text-xs text-gray-600 text-center">
                  AI will identify type, weight, purity, design style
                </p>
                <input
                  ref={jewelryInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => handleJewelryDetection(e.target.files[0])}
                  className="hidden"
                  disabled={detectingJewelry}
                />
                <Button
                  type="button"
                  onClick={() => jewelryInputRef.current?.click()}
                  disabled={detectingJewelry}
                  className="flex items-center gap-2 bg-gradient-to-r from-cyan-500 to-blue-600 text-white hover:from-cyan-600 hover:to-blue-700"
                >
                  {detectingJewelry ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Detecting...
                    </>
                  ) : (
                    <>
                      <Upload className="h-5 w-5" />
                      Upload Jewelry Photo
                    </>
                  )}
                </Button>
              </label>
            </div>

            {/* Jewelry Detection Results */}
            {jewelryData && (
              <div className="p-4 bg-white rounded-lg border-2 border-cyan-300 space-y-3">
                <p className="text-sm font-bold text-cyan-900 flex items-center gap-2">
                  <ImageIcon className="h-4 w-4" />
                  AI Detected Jewelry:
                </p>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-gray-600">Type:</span>
                    <p className="font-semibold text-gray-900 capitalize">{jewelryData.item_type}</p>
                  </div>
                  <div>
                    <span className="text-gray-600">Est. Weight:</span>
                    <p className="font-semibold text-gray-900">{jewelryData.estimated_weight_grams}g</p>
                  </div>
                  <div>
                    <span className="text-gray-600">Purity:</span>
                    <p className="font-semibold text-gray-900">{jewelryData.purity_estimate}</p>
                  </div>
                  <div>
                    <span className="text-gray-600">Style:</span>
                    <p className="font-semibold text-gray-900">{jewelryData.design_style}</p>
                  </div>
                </div>
                <div>
                  <span className="text-xs text-gray-600">Description:</span>
                  <p className="text-xs text-gray-800 mt-1">{jewelryData.description}</p>
                </div>
                {jewelryData.has_stones && (
                  <div className="p-2 bg-yellow-50 rounded border border-yellow-300">
                    <p className="text-xs text-yellow-800">
                      💎 Stones detected: {jewelryData.stone_type_guess || 'Unknown type'}
                    </p>
                  </div>
                )}
                <div className="text-xs text-gray-500 pt-2 border-t">
                  Confidence: {((jewelryData.confidence || 0) * 100).toFixed(0)}%
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* Image Preview */}
        {previewImage && (
          <div className="mt-4">
            <p className="text-xs text-gray-600 mb-2">📷 Uploaded Image:</p>
            <img
              src={previewImage}
              alt="Preview"
              className="w-full max-h-64 object-contain rounded-lg border-2 border-gray-300"
            />
          </div>
        )}

        {/* Instructions */}
        <div className="p-3 bg-blue-100 rounded-lg border border-blue-300">
          <p className="text-xs text-blue-800 font-semibold mb-1">💡 Tips for best results:</p>
          <ul className="text-xs text-blue-700 space-y-1">
            <li>• Use good lighting and avoid shadows</li>
            <li>• Ensure text is clear and readable</li>
            <li>• Capture entire form or jewelry piece</li>
            <li>• Avoid blur - hold steady or use tripod</li>
            <li>• Works with Gujarati, Hindi, and English text</li>
          </ul>
        </div>
      </div>
    </Card>
  );
}
