/**
 * Jewellery Card Module
 * Create jewellery cards with photos and details, send to centers via WhatsApp
 */
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import Header from '../components/Header';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import { Camera, Send, X, Image as ImageIcon } from 'lucide-react';

const PURITY_OPTIONS = ['24K999', '22K92', '20K84', '18K76'];

const PRODUCT_OPTIONS = [
  'COPPER BANGLES',
  'RUDRAKSH MARA',
  'RUDRAKSH LUCKY',
  'ANTIQUE PENDENT',
  'ANTIQUE HAR',
  'ANTIQUE EARING',
  'ANTIQUE SET PATO',
  'OTHER'
];

const JewelleryCard = () => {
  const navigate = useNavigate();
  const { user, isAdmin, isStaff } = useAuth();

  // Form state
  const [formData, setFormData] = useState({
    customerName: '',
    purity: '22K92',
    productName: 'COPPER BANGLES',
    customProductName: '',
    grossWeight: '',
    lessWeight: '',
    netWeight: '',
    huid: ''
  });

  const [capturedImage, setCapturedImage] = useState(null);
  const [imageFile, setImageFile] = useState(null);

  // Access control
  useEffect(() => {
    if (!isAdmin() && !isStaff()) {
      toast.error('Access denied. Admin or Staff privileges required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin, isStaff]);

  // Auto-calculate net weight
  useEffect(() => {
    const gw = parseFloat(formData.grossWeight) || 0;
    const lw = parseFloat(formData.lessWeight) || 0;

    if (gw > 0) {
      const nw = gw - lw;
      setFormData(prev => ({ ...prev, netWeight: nw.toFixed(3) }));
    } else {
      setFormData(prev => ({ ...prev, netWeight: '' }));
    }
  }, [formData.grossWeight, formData.lessWeight]);

  // Handle image capture/upload
  const handleImageCapture = (e) => {
    const file = e.target.files[0];
    if (file) {
      setImageFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setCapturedImage(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  // Remove image
  const handleRemoveImage = () => {
    setCapturedImage(null);
    setImageFile(null);
  };

  // Generate card message
  const generateCardMessage = () => {
    const productName = formData.productName === 'OTHER'
      ? formData.customProductName
      : formData.productName;

    let message = `NAME: ${formData.customerName}\n`;
    message += `PURITY: ${formData.purity}\n`;
    message += `ITEM NAME: ${productName}\n`;

    // Only add weight info if gross weight is entered and > 0
    const gw = parseFloat(formData.grossWeight) || 0;
    if (gw > 0) {
      const lw = parseFloat(formData.lessWeight) || 0;
      const nw = parseFloat(formData.netWeight) || 0;
      message += `GW: ${gw}GM LW: ${lw}GM NW: ${nw}GM\n`;
    }

    // Only add HUID if entered
    if (formData.huid && formData.huid.trim() !== '') {
      message += `HUID: ${formData.huid}`;
    }

    return message;
  };

  // Validate form
  const validateForm = () => {
    if (!capturedImage) {
      toast.error('Please capture or upload an image');
      return false;
    }
    if (!formData.customerName.trim()) {
      toast.error('Please enter customer name');
      return false;
    }
    if (formData.productName === 'OTHER' && !formData.customProductName.trim()) {
      toast.error('Please enter product name');
      return false;
    }
    return true;
  };

  // Share to WhatsApp - Research-based implementation
  const shareToWhatsApp = async (phoneNumber, centerName) => {
    if (!validateForm()) return;

    try {
      const message = generateCardMessage();

      // Convert base64 to blob
      const response = await fetch(capturedImage);
      const blob = await response.blob();
      const file = new File([blob], `jewellery-card-${formData.customerName.replace(/\s+/g, '-')}.jpg`, { type: 'image/jpeg' });

      // BEST METHOD: Web Share API (works on mobile, includes image)
      // When user selects WhatsApp, both image and text will be there
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: `${centerName} - ${formData.customerName}`,
            text: message,
            files: [file]
          });
          toast.success(`Shared to ${centerName}! Image and text ready - just click send in WhatsApp!`);
          return;
        } catch (error) {
          if (error.name === 'AbortError') {
            // User cancelled
            return;
          }
          console.log('Share with files failed, trying alternatives...', error);
        }
      }

      // ALTERNATIVE: If file sharing not supported, open WhatsApp with text + guide user
      const encodedMessage = encodeURIComponent(message);

      // Try to open WhatsApp with specific number
      // Format: https://wa.me/917435019019?text=message
      const whatsappUrl = `https://wa.me/${phoneNumber}?text=${encodedMessage}`;

      // Create a temporary URL for the image (for user to access)
      const imageUrl = URL.createObjectURL(blob);

      // Open WhatsApp
      const whatsappWindow = window.open(whatsappUrl, '_blank');

      if (whatsappWindow) {
        // Show instruction to user
        toast.info(`WhatsApp opened for ${centerName}! Message is ready. Tap + button and select "Photo & Video" to attach the image from your recent photos.`, {
          duration: 8000
        });

        // Also trigger download so image is in gallery
        const link = document.createElement('a');
        link.href = capturedImage;
        link.download = `jewellery-card-${formData.customerName.replace(/\s+/g, '-')}.jpg`;
        link.click();

        // Clean up
        setTimeout(() => URL.revokeObjectURL(imageUrl), 10000);
      } else {
        toast.error('Please allow popups to open WhatsApp');
      }

    } catch (error) {
      console.error('Error sharing to WhatsApp:', error);
      toast.error('Failed to share. Please try again.');
    }
  };

  // Reset form
  const handleReset = () => {
    setFormData({
      customerName: '',
      purity: '22K92',
      productName: 'COPPER BANGLES',
      customProductName: '',
      grossWeight: '',
      lessWeight: '',
      netWeight: '',
      huid: ''
    });
    setCapturedImage(null);
    setImageFile(null);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 via-pink-50 to-purple-100 dark:from-gray-900 dark:via-purple-900 dark:to-gray-900 transition-colors">
      <Header
        title="Jewellery Card"
        subtitle="Create jewellery cards with photos and send to centers"
      />

      <div className="container mx-auto px-4 py-6 max-w-4xl">
        <Card className="overflow-hidden border-2 border-purple-200 dark:border-purple-800 shadow-2xl">
          {/* Header */}
          <div className="bg-gradient-to-r from-purple-600 via-pink-600 to-purple-700 p-6">
            <h2 className="text-2xl font-bold text-white flex items-center gap-3">
              <Camera className="h-7 w-7" />
              Create Jewellery Card
            </h2>
            <p className="text-purple-100 mt-1">Capture details and share with centers</p>
          </div>

          {/* Form */}
          <div className="p-6 space-y-6">
            {/* Image Capture Section */}
            <div>
              <Label className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-3 block">
                Jewellery Photo *
              </Label>

              {!capturedImage ? (
                <div className="border-2 border-dashed border-purple-300 dark:border-purple-700 rounded-xl p-8 text-center bg-purple-50/50 dark:bg-purple-900/10">
                  <label htmlFor="imageCapture" className="cursor-pointer">
                    <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-purple-100 dark:bg-purple-900/30 mb-4">
                      <Camera className="h-10 w-10 text-purple-600 dark:text-purple-400" />
                    </div>
                    <p className="text-gray-700 dark:text-gray-300 font-medium mb-2">
                      Click to Capture or Upload Photo
                    </p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Take a photo or choose from gallery
                    </p>
                  </label>
                  <input
                    id="imageCapture"
                    type="file"
                    accept="image/*"
                    onChange={handleImageCapture}
                    className="hidden"
                  />
                </div>
              ) : (
                <div className="relative rounded-xl overflow-hidden border-2 border-purple-300 dark:border-purple-700">
                  <img
                    src={capturedImage}
                    alt="Captured jewellery"
                    className="w-full h-auto max-h-96 object-contain bg-gray-100 dark:bg-gray-800"
                  />
                  <button
                    onClick={handleRemoveImage}
                    className="absolute top-3 right-3 bg-red-500 hover:bg-red-600 text-white p-2 rounded-full shadow-lg transition-all"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              )}
            </div>

            {/* Customer Name */}
            <div>
              <Label htmlFor="customerName" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Customer Name *
              </Label>
              <Input
                id="customerName"
                type="text"
                value={formData.customerName}
                onChange={(e) => setFormData(prev => ({ ...prev, customerName: e.target.value }))}
                placeholder="Enter customer name"
                className="mt-2 h-12 text-lg border-2"
              />
            </div>

            {/* Purity */}
            <div>
              <Label htmlFor="purity" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Purity *
              </Label>
              <select
                id="purity"
                value={formData.purity}
                onChange={(e) => setFormData(prev => ({ ...prev, purity: e.target.value }))}
                className="mt-2 w-full h-12 px-4 text-lg border-2 border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
              >
                {PURITY_OPTIONS.map(option => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </div>

            {/* Product Name */}
            <div>
              <Label htmlFor="productName" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Product Name *
              </Label>
              <select
                id="productName"
                value={formData.productName}
                onChange={(e) => setFormData(prev => ({ ...prev, productName: e.target.value, customProductName: '' }))}
                className="mt-2 w-full h-12 px-4 text-lg border-2 border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
              >
                {PRODUCT_OPTIONS.map(option => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>

              {/* Custom Product Name Field (shown when OTHER is selected) */}
              {formData.productName === 'OTHER' && (
                <Input
                  type="text"
                  value={formData.customProductName}
                  onChange={(e) => setFormData(prev => ({ ...prev, customProductName: e.target.value.toUpperCase() }))}
                  placeholder="Enter custom product name"
                  className="mt-3 h-12 text-lg border-2 uppercase"
                />
              )}
            </div>

            {/* Weight Fields */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Gross Weight */}
              <div>
                <Label htmlFor="grossWeight" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  Gross Weight (GM)
                </Label>
                <Input
                  id="grossWeight"
                  type="number"
                  step="0.001"
                  value={formData.grossWeight}
                  onChange={(e) => setFormData(prev => ({ ...prev, grossWeight: e.target.value }))}
                  placeholder="0.000"
                  className="mt-2 h-12 text-lg border-2"
                />
              </div>

              {/* Less Weight */}
              <div>
                <Label htmlFor="lessWeight" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  Less Weight (GM)
                </Label>
                <Input
                  id="lessWeight"
                  type="number"
                  step="0.001"
                  value={formData.lessWeight}
                  onChange={(e) => setFormData(prev => ({ ...prev, lessWeight: e.target.value }))}
                  placeholder="0.000"
                  className="mt-2 h-12 text-lg border-2"
                  disabled={!formData.grossWeight || parseFloat(formData.grossWeight) === 0}
                />
              </div>

              {/* Net Weight (Auto-calculated) */}
              <div>
                <Label htmlFor="netWeight" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  Net Weight (GM)
                </Label>
                <Input
                  id="netWeight"
                  type="text"
                  value={formData.netWeight}
                  readOnly
                  placeholder="Auto-calculated"
                  className="mt-2 h-12 text-lg border-2 bg-gray-100 dark:bg-gray-700"
                />
              </div>
            </div>

            {/* HUID */}
            <div>
              <Label htmlFor="huid" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                HUID (Optional)
              </Label>
              <Input
                id="huid"
                type="text"
                value={formData.huid}
                onChange={(e) => setFormData(prev => ({ ...prev, huid: e.target.value.toUpperCase() }))}
                placeholder="Enter HUID"
                className="mt-2 h-12 text-lg border-2 uppercase"
              />
            </div>

            {/* Preview Card Message */}
            {capturedImage && formData.customerName && (
              <div className="bg-purple-50 dark:bg-purple-900/20 border-2 border-purple-200 dark:border-purple-700 rounded-xl p-5">
                <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-3 flex items-center gap-2">
                  <ImageIcon className="h-5 w-5" />
                  Message Preview
                </h3>
                <pre className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap font-mono">
                  {generateCardMessage()}
                </pre>
              </div>
            )}

            {/* Action Buttons */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
              <Button
                onClick={() => shareToWhatsApp('917435019019', 'Shreeji')}
                className="h-14 text-lg font-semibold bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white shadow-lg"
              >
                <Send className="h-5 w-5 mr-2" />
                Send to Shreeji
              </Button>

              <Button
                onClick={() => shareToWhatsApp('917016348099', 'VAB')}
                className="h-14 text-lg font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white shadow-lg"
              >
                <Send className="h-5 w-5 mr-2" />
                Send to VAB
              </Button>
            </div>

            {/* Reset Button */}
            <div className="text-center pt-2">
              <Button
                onClick={handleReset}
                variant="outline"
                className="h-12 px-8 text-lg font-semibold border-2"
              >
                <X className="h-5 w-5 mr-2" />
                Reset Form
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default JewelleryCard;
