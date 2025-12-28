import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import {
  ArrowLeft,
  Upload,
  FileSpreadsheet,
  Users,
  CheckCircle2,
  AlertCircle,
  Download,
  Info
} from 'lucide-react';
import { Badge } from '../../components/ui/badge';

/**
 * 📤 Upload Recipients Excel
 *
 * Drag & drop Excel upload with:
 * - File validation
 * - Preview of parsed data
 * - Template download
 */
const UploadRecipients = () => {
  const navigate = useNavigate();
  const { campaignId } = useParams();
  const [campaign, setCampaign] = useState(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);

  useEffect(() => {
    fetchCampaign();
  }, [campaignId]);

  const fetchCampaign = async () => {
    try {
      const response = await fetch(`/api/bulk-whatsapp/campaigns/${campaignId}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setCampaign(data.campaign);
      } else {
        toast.error('Failed to load campaign');
        navigate('/bulk-whatsapp');
      }
    } catch (error) {
      console.error('Fetch campaign error:', error);
      toast.error('Failed to load campaign');
    }
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleFileInput = (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0]);
    }
  };

  const handleFileSelect = (file) => {
    // Validate file type
    const validTypes = [
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.xlsx',
      '.xls'
    ];

    const isValid = validTypes.some(type =>
      file.type === type || file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls')
    );

    if (!isValid) {
      toast.error('Please upload an Excel file (.xlsx or .xls)');
      return;
    }

    // Check file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must be less than 5MB');
      return;
    }

    setSelectedFile(file);
  };

  const handleUpload = async () => {
    if (!selectedFile) {
      toast.error('Please select a file first');
      return;
    }

    setUploading(true);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);

      const response = await fetch(`/api/bulk-whatsapp/campaigns/${campaignId}/upload-excel`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: formData
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success(`✅ ${data.total_recipients} recipients uploaded successfully!`);
        navigate(`/bulk-whatsapp/campaigns/${campaignId}`);
      } else {
        toast.error(data.detail || 'Failed to upload recipients');
      }
    } catch (error) {
      console.error('Upload error:', error);
      toast.error('Failed to upload recipients');
    } finally {
      setUploading(false);
    }
  };

  const downloadTemplate = () => {
    // Create sample Excel template
    const csvContent = 'first_name,last_name,phone\nRakesh,Patel,9876543210\nPriya,Shah,+919876543211\nAmit,Kumar,9988776655';
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bulk_whatsapp_template.csv';
    a.click();
    window.URL.revokeObjectURL(url);
  };

  if (!campaign) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-green-50 to-emerald-50 p-6 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto"></div>
          <p className="text-slate-600 mt-4">Loading campaign...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-emerald-50 p-6">
      {/* Header */}
      <div className="max-w-4xl mx-auto mb-6">
        <Button
          variant="ghost"
          onClick={() => navigate('/bulk-whatsapp')}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Campaigns
        </Button>

        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-3">
              <Upload className="h-8 w-8 text-green-600" />
              Upload Recipients
            </h1>
            <p className="text-slate-600 mt-1">
              Campaign: <strong>{campaign.name}</strong>
            </p>
          </div>

          <Badge className="bg-green-100 text-green-700 border border-green-300 px-4 py-2">
            Step 2 of 3
          </Badge>
        </div>
      </div>

      <div className="max-w-4xl mx-auto space-y-6">
        {/* Instructions Card */}
        <Card className="p-6 border-2 border-blue-200 bg-blue-50/50">
          <h2 className="text-lg font-bold text-slate-800 mb-3 flex items-center gap-2">
            <Info className="h-5 w-5 text-blue-600" />
            Excel File Requirements
          </h2>

          <div className="space-y-3 text-sm text-slate-700">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5" />
              <div>
                <strong>Required columns:</strong> first_name, phone
              </div>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5" />
              <div>
                <strong>Optional columns:</strong> last_name, any custom fields
              </div>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5" />
              <div>
                <strong>Phone format:</strong> Can be with or without country code (+91 or just 10 digits)
              </div>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5" />
              <div>
                <strong>Custom fields:</strong> Any additional columns will be available as variables (e.g., {'{city}'}, {'{amount}'})
              </div>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={downloadTemplate}
            className="mt-4 border-blue-300 hover:bg-blue-100"
          >
            <Download className="h-4 w-4 mr-2" />
            Download Sample Template
          </Button>
        </Card>

        {/* Upload Area */}
        <Card className="p-8 border-2 border-dashed border-green-300 bg-white">
          <div
            className={`relative ${dragActive ? 'bg-green-50' : ''}`}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
          >
            {!selectedFile ? (
              <div className="text-center py-12">
                <FileSpreadsheet className="h-16 w-16 text-green-600 mx-auto mb-4" />
                <h3 className="text-xl font-bold text-slate-800 mb-2">
                  Upload Excel File
                </h3>
                <p className="text-slate-600 mb-6">
                  Drag & drop your Excel file here, or click to browse
                </p>

                <input
                  type="file"
                  id="file-input"
                  className="hidden"
                  accept=".xlsx,.xls"
                  onChange={handleFileInput}
                />
                <label htmlFor="file-input">
                  <Button
                    type="button"
                    className="bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white"
                    onClick={() => document.getElementById('file-input').click()}
                  >
                    <Upload className="h-4 w-4 mr-2" />
                    Choose File
                  </Button>
                </label>

                <p className="text-xs text-slate-500 mt-4">
                  Supported formats: .xlsx, .xls (Max 5MB)
                </p>
              </div>
            ) : (
              <div className="py-8">
                <div className="flex items-center justify-center gap-4 mb-6">
                  <FileSpreadsheet className="h-12 w-12 text-green-600" />
                  <div className="text-left">
                    <p className="font-semibold text-slate-800">{selectedFile.name}</p>
                    <p className="text-sm text-slate-500">
                      {(selectedFile.size / 1024).toFixed(2)} KB
                    </p>
                  </div>
                  <CheckCircle2 className="h-8 w-8 text-green-600" />
                </div>

                <div className="flex justify-center gap-4">
                  <Button
                    variant="outline"
                    onClick={() => setSelectedFile(null)}
                    disabled={uploading}
                  >
                    Remove
                  </Button>
                  <Button
                    className="bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white"
                    onClick={handleUpload}
                    disabled={uploading}
                  >
                    {uploading ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                        Uploading...
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4 mr-2" />
                        Upload & Parse Recipients
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Example Preview Card */}
        <Card className="p-6 border-2">
          <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
            <Users className="h-5 w-5 text-slate-600" />
            Example: What Happens Next
          </h3>

          <div className="space-y-3 text-sm">
            <div className="flex gap-3">
              <div className="flex-shrink-0 w-8 h-8 bg-green-100 rounded-full flex items-center justify-center">
                <span className="text-green-700 font-bold">1</span>
              </div>
              <div>
                <p className="font-semibold text-slate-800">Excel Parsing</p>
                <p className="text-slate-600">System extracts customer data and validates phone numbers</p>
              </div>
            </div>

            <div className="flex gap-3">
              <div className="flex-shrink-0 w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                <span className="text-blue-700 font-bold">2</span>
              </div>
              <div>
                <p className="font-semibold text-slate-800">Message Generation</p>
                <p className="text-slate-600">Templates personalized with each customer's data</p>
                <div className="mt-2 p-2 bg-slate-50 rounded text-xs font-mono">
                  Template: "{campaign.message_template}"<br/>
                  → "Hey Rakesh, Happy New Year from Navrang Jewellers!"
                </div>
              </div>
            </div>

            <div className="flex gap-3">
              <div className="flex-shrink-0 w-8 h-8 bg-purple-100 rounded-full flex items-center justify-center">
                <span className="text-purple-700 font-bold">3</span>
              </div>
              <div>
                <p className="font-semibold text-slate-800">Ready to Send</p>
                <p className="text-slate-600">Review recipients and start campaign when ready</p>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default UploadRecipients;
