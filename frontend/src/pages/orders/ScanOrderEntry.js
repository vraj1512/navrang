import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ArrowLeft, Camera, Upload, Settings, RotateCw } from 'lucide-react';
import { toast } from 'sonner';

/**
 * 📷 SCAN ORDER ENTRY - OCR-Powered Order Book Scanning
 *
 * PHASE 2 IMPLEMENTATION (Placeholder for now)
 * Will integrate:
 * - Google Cloud Vision / Tesseract OCR / Azure Computer Vision
 * - Claude / GPT-4 for data extraction
 * - Supports handwritten Gujarati text
 */
const ScanOrderEntry = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const [selectedImage, setSelectedImage] = useState(null);
  const [extractedData, setExtractedData] = useState(null);
  const [processing, setProcessing] = useState(false);

  const handleFileSelect = (event) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        setSelectedImage(e.target.result);
        toast.success('Image selected');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleScan = async () => {
    if (!selectedImage) {
      toast.error('Please select an image first');
      return;
    }

    setProcessing(true);
    toast.info('Processing image with AI...');

    // TODO: Send image to backend for OCR processing
    // Simulating API call
    setTimeout(() => {
      setProcessing(false);
      toast.success('OCR processing complete');
      // Mock extracted data
      setExtractedData({
        customer_name: 'રમેશભાઈ પટેલ',
        phone: '9876543210',
        items: [
          { type: 'Necklace Set', weight: '80g', purity: '22K' }
        ],
        amount: '₹10,00,000',
        confidence: 92
      });
    }, 3000);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-cyan-50 dark:from-blue-900/20 dark:to-cyan-900/20 pb-20">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 shadow-lg sticky top-0 z-10 p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate('/orders/dashboard')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Camera className="h-5 w-5 text-blue-500" />
                Scan Order Entry
              </h1>
              <p className="text-xs text-gray-500">OCR from order book</p>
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
        {/* Upload Interface */}
        <Card className="p-8">
          <div className="text-center">
            {!selectedImage ? (
              <>
                <div className="mb-6">
                  <div className="inline-flex items-center justify-center w-32 h-32 bg-gradient-to-br from-blue-500 to-cyan-500 rounded-full">
                    <Camera className="h-16 w-16 text-white" />
                  </div>
                </div>
                <h2 className="text-2xl font-bold mb-2">Upload Order Book Page</h2>
                <p className="text-gray-600 dark:text-gray-400 mb-6">
                  Take a photo or upload an image
                </p>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileSelect}
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                />
                <div className="flex gap-3 justify-center">
                  <Button
                    size="lg"
                    onClick={() => fileInputRef.current?.click()}
                    className="bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white"
                  >
                    <Camera className="h-5 w-5 mr-2" />
                    Take Photo
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-5 w-5 mr-2" />
                    Upload Image
                  </Button>
                </div>
              </>
            ) : (
              <>
                <img
                  src={selectedImage}
                  alt="Selected order book page"
                  className="max-w-full h-auto rounded-lg mb-4 border-4 border-blue-500"
                />
                <div className="flex gap-3 justify-center">
                  <Button
                    onClick={handleScan}
                    disabled={processing}
                    className="bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white"
                  >
                    {processing ? (
                      <>
                        <RotateCw className="h-5 w-5 mr-2 animate-spin" />
                        Processing...
                      </>
                    ) : (
                      <>
                        <Camera className="h-5 w-5 mr-2" />
                        Scan & Extract
                      </>
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSelectedImage(null);
                      setExtractedData(null);
                    }}
                  >
                    <RotateCw className="h-5 w-5 mr-2" />
                    Retake
                  </Button>
                </div>
              </>
            )}
          </div>
        </Card>

        {/* Extracted Data Preview */}
        {extractedData && (
          <Card className="p-6 bg-green-50 dark:bg-green-900/20">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-green-900 dark:text-green-100">Extracted Data:</h3>
              <Badge variant="secondary">
                {extractedData.confidence}% Confidence
              </Badge>
            </div>
            <div className="space-y-2 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div className="text-gray-600 dark:text-gray-400">Customer:</div>
                <div className="font-semibold">{extractedData.customer_name}</div>
                <div className="text-gray-600 dark:text-gray-400">Phone:</div>
                <div className="font-semibold">{extractedData.phone}</div>
                <div className="text-gray-600 dark:text-gray-400">Amount:</div>
                <div className="font-semibold">{extractedData.amount}</div>
              </div>
            </div>
            <div className="mt-4 pt-4 border-t dark:border-green-800">
              <p className="text-xs text-green-800 dark:text-green-200 mb-3">
                Please review and correct if needed
              </p>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => navigate('/orders/new')}>
                  Review & Edit
                </Button>
                <Button variant="outline" className="flex-1" onClick={() => navigate('/orders/new')}>
                  Accept & Create
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Instructions */}
        <Card className="p-6 bg-blue-50 dark:bg-blue-900/20">
          <h3 className="font-bold mb-3 text-blue-900 dark:text-blue-100">Tips for best results:</h3>
          <ul className="list-disc list-inside space-y-2 text-sm text-blue-800 dark:text-blue-200">
            <li>Ensure good lighting on the page</li>
            <li>Hold camera steady and parallel to page</li>
            <li>Make sure text is clearly visible</li>
            <li>Works with both handwritten and printed text</li>
            <li>Supports Gujarati and English text</li>
          </ul>
        </Card>

        {/* Configuration Notice */}
        <Card className="p-6 bg-yellow-50 dark:bg-yellow-900/20">
          <h3 className="font-bold mb-2 text-yellow-900 dark:text-yellow-100">⚙️ OCR Configuration Required</h3>
          <p className="text-sm text-yellow-800 dark:text-yellow-200 mb-3">
            To enable scan entry, configure your preferred OCR provider in Settings:
          </p>
          <ul className="text-sm text-yellow-800 dark:text-yellow-200 space-y-1">
            <li>• Google Cloud Vision (Recommended for Gujarati)</li>
            <li>• Tesseract OCR (Free, open-source)</li>
            <li>• Azure Computer Vision</li>
            <li>• Data extraction: Claude, GPT-4, Gemini</li>
          </ul>
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => navigate('/orders/settings')}
          >
            <Settings className="h-4 w-4 mr-2" />
            Configure OCR Settings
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

export default ScanOrderEntry;
