import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ArrowLeft, Camera, Upload, Settings, RotateCw, CheckCircle2, Star } from 'lucide-react';
import { toast } from 'sonner';

/**
 * 📷 LUXURY GOLD SCAN ORDER ENTRY - OCR-Powered Order Book Scanning
 *
 * PHASE 2 IMPLEMENTATION (Placeholder for now)
 * Will integrate:
 * - Google Cloud Vision / Tesseract OCR / Azure Computer Vision
 * - Claude / GPT-4 for data extraction
 * - Supports handwritten Gujarati text
 *
 * Premium gold jewellery theme for consistency with Order Manager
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
    <div className="min-h-screen bg-gradient-to-br bg-gray-50 dark:from-gray-900 dark:bg-gray-900 dark:to-gray-900 pb-20">
      {/* 🏆 LUXURY GOLD HEADER */}
      <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 shadow-2xl sticky top-0 z-10">
        <div className="p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/')}
                className="text-white hover:bg-white/20 backdrop-blur-sm"
                title="Back to Dashboard"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div className="flex items-center gap-3">
                <div className="bg-white/20 backdrop-blur-sm p-2 rounded-xl">
                  <Camera className="h-6 w-6 text-white animate-pulse" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    Scan Order Entry
                    <Star className="h-4 w-4 text-yellow-200 animate-pulse" />
                  </h1>
                  <p className="text-xs text-emerald-100">OCR from order book</p>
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
          <Badge className="bg-white/90 text-emerald-700 border-0 font-bold text-xs">
            🚧 Phase 2: AI Integration Coming Soon
          </Badge>
        </div>
      </div>

      <div className="p-4 space-y-6">
        {/* Upload Interface */}
        <Card className="p-8 bg-white/80 backdrop-blur-sm border-2 border-gray-200 shadow-xl">
          <div className="text-center">
            {!selectedImage ? (
              <>
                <div className="mb-6">
                  <div className="inline-flex items-center justify-center w-32 h-32 bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-full shadow-2xl">
                    <Camera className="h-16 w-16 text-white" />
                  </div>
                </div>
                <h2 className="text-2xl font-bold mb-2 text-emerald-900">Upload Order Book Page</h2>
                <p className="text-emerald-700 mb-6">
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
                    className="bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white font-bold shadow-xl"
                  >
                    <Camera className="h-5 w-5 mr-2" />
                    Take Photo
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    className="border-gray-300 text-emerald-700 hover:bg-emerald-50 font-semibold"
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
                  className="max-w-full h-auto rounded-lg mb-4 border-4 border-gray-400 shadow-lg"
                />
                <div className="flex gap-3 justify-center">
                  <Button
                    onClick={handleScan}
                    disabled={processing}
                    className="bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white font-bold shadow-xl"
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
                    className="border-gray-300 text-emerald-700 hover:bg-emerald-50 font-semibold"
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
          <Card className="p-6 bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-green-900 flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" />
                Extracted Data:
              </h3>
              <Badge className="bg-green-600 text-white border-0 shadow-md">
                {extractedData.confidence}% Confidence
              </Badge>
            </div>
            <div className="space-y-2 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div className="text-green-700">Customer:</div>
                <div className="font-semibold text-green-900">{extractedData.customer_name}</div>
                <div className="text-green-700">Phone:</div>
                <div className="font-semibold text-green-900">{extractedData.phone}</div>
                <div className="text-green-700">Amount:</div>
                <div className="font-semibold text-green-900">{extractedData.amount}</div>
              </div>
            </div>
            <div className="mt-4 pt-4 border-t-2 border-green-300">
              <p className="text-xs text-green-800 mb-3">
                Please review and correct if needed
              </p>
              <div className="flex gap-2">
                <Button
                  className="flex-1 bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white font-bold"
                  onClick={() => navigate('/orders/new')}
                >
                  Review & Edit
                </Button>
                <Button
                  variant="outline"
                  className="flex-1 border-green-300 text-green-700 hover:bg-green-50 font-semibold"
                  onClick={() => navigate('/orders/new')}
                >
                  Accept & Create
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Instructions */}
        <Card className="p-6 bg-gradient-to-br from-blue-50 to-blue-100 border-2 border-blue-200 shadow-xl">
          <h3 className="font-bold mb-3 text-blue-900 flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5" />
            Tips for best results:
          </h3>
          <ul className="list-disc list-inside space-y-2 text-sm text-blue-800">
            <li>Ensure good lighting on the page</li>
            <li>Hold camera steady and parallel to page</li>
            <li>Make sure text is clearly visible</li>
            <li>Works with both handwritten and printed text</li>
            <li>Supports Gujarati and English text</li>
          </ul>
        </Card>

        {/* Configuration Notice */}
        <Card className="p-6 bg-gradient-to-br from-yellow-50 to-amber-100 border-2 border-yellow-300 shadow-xl">
          <h3 className="font-bold mb-2 text-yellow-900 flex items-center gap-2">
            <Settings className="h-5 w-5" />
            OCR Configuration Required
          </h3>
          <p className="text-sm text-yellow-800 mb-3">
            To enable scan entry, configure your preferred OCR provider in Settings:
          </p>
          <ul className="text-sm text-yellow-800 space-y-1 mb-4">
            <li>• Google Cloud Vision (Recommended for Gujarati)</li>
            <li>• Tesseract OCR (Free, open-source)</li>
            <li>• Azure Computer Vision</li>
            <li>• Data extraction: Claude, GPT-4, Gemini</li>
          </ul>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/orders/settings')}
            className="border-yellow-400 text-yellow-800 hover:bg-yellow-50"
          >
            <Settings className="h-4 w-4 mr-2" />
            Configure OCR Settings
          </Button>
        </Card>

        {/* Fallback Button */}
        <Button
          variant="outline"
          className="w-full border-gray-300 text-emerald-700 hover:bg-emerald-50 font-semibold"
          onClick={() => navigate('/orders/new')}
        >
          Use Manual Entry Instead
        </Button>
      </div>
    </div>
  );
};

export default ScanOrderEntry;
