import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Toaster } from '../components/ui/sonner';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { get, del } from '../utils/api';
import ImageModal from '../components/ImageModal';
import ConfirmDialog from '../components/ConfirmDialog';
import { convertToApiUrl } from '../utils/imageUtils';

const R2ImageManager = () => {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [images, setImages] = useState([]);
  const [stats, setStats] = useState({
    total_count: 0,
    total_size_mb: 0,
    orphaned_count: 0,
    linked_count: 0
  });
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('all'); // 'all', 'orphaned', 'linked'
  const [showImageModal, setShowImageModal] = useState(false);
  const [currentImage, setCurrentImage] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    onConfirm: null,
    confirmText: 'Confirm',
    confirmVariant: 'default',
  });

  useEffect(() => {
    if (!isAdmin()) {
      toast.error('Access denied. Admin privileges required.');
      navigate('/dashboard');
      return;
    }
    fetchImages();
  }, [isAdmin, navigate]);

  const fetchImages = async () => {
    setLoading(true);
    try {
      const response = await get('/r2-images');
      setImages(response.data.images);
      setStats({
        total_count: response.data.total_count,
        total_size_mb: response.data.total_size_mb,
        orphaned_count: response.data.orphaned_count,
        linked_count: response.data.linked_count
      });
    } catch (error) {
      console.error('Error fetching R2 images:', error);
      toast.error('Failed to load R2 images');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteImage = (imageKey, isOrphaned) => {
    const title = isOrphaned ? 'Delete Orphaned Image' : 'Force Delete Linked Image';
    const description = isOrphaned
      ? `Delete orphaned image "${imageKey}"?\n\nThis action cannot be undone.`
      : `⚠️ WARNING: This image is linked to entries!\n\nAre you sure you want to force delete "${imageKey}"?\n\nThis may break entry records!\n\nThis action cannot be undone.`;

    setConfirmDialog({
      open: true,
      title,
      description,
      confirmText: isOrphaned ? 'Delete' : 'Force Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          const response = await del(`/r2-images/${imageKey}${isOrphaned ? '' : '?force=true'}`);

          if (response.data.success) {
            toast.success(response.data.message);
            fetchImages(); // Refresh list
          } else {
            toast.error(response.data.message);
          }
        } catch (error) {
          console.error('Error deleting image:', error);
          toast.error(error.response?.data?.detail || 'Failed to delete image');
        }
      },
    });
  };

  const viewImage = (imageKey) => {
    setCurrentImage(convertToApiUrl(imageKey));
    setShowImageModal(true);
  };

  const viewEntry = (entryId) => {
    // Navigate to data management and highlight the entry
    navigate(`/data-management?entry_id=${entryId}`);
  };

  const getImageType = (image) => {
    if (image.is_orphaned) return 'orphaned';
    const hasVoucher = image.linked_entries.some(e => e.type === 'voucher');
    const hasJewellery = image.linked_entries.some(e => e.type === 'jewellery');
    if (hasVoucher && hasJewellery) return 'mixed';
    if (hasVoucher) return 'voucher';
    if (hasJewellery) return 'jewellery';
    return 'unknown';
  };

  const getImageTypeBadge = (type) => {
    switch(type) {
      case 'voucher':
        return { icon: '📄', label: 'Voucher', color: 'bg-blue-600' };
      case 'jewellery':
        return { icon: '💎', label: 'Jewellery', color: 'bg-purple-600' };
      case 'mixed':
        return { icon: '📄💎', label: 'Mixed', color: 'bg-indigo-600' };
      default:
        return { icon: '❓', label: 'Unknown', color: 'bg-gray-600' };
    }
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  // Filter images based on selected filter and search term
  const filteredImages = images.filter(img => {
    // Apply filter
    if (filter === 'orphaned' && !img.is_orphaned) return false;
    if (filter === 'linked' && img.is_orphaned) return false;

    // Apply search
    if (searchTerm) {
      const search = searchTerm.toLowerCase();
      return (
        img.key.toLowerCase().includes(search) ||
        img.linked_entries.some(entry =>
          entry.supplier_name?.toLowerCase().includes(search) ||
          entry.entry_id?.toLowerCase().includes(search)
        )
      );
    }

    return true;
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Toaster position="top-right" />

      {/* Header */}
      <div className="relative bg-gradient-to-r from-blue-900 via-indigo-800 to-purple-900 text-white shadow-2xl">
        <div className="absolute inset-0 bg-black/10"></div>
        <div className="relative container mx-auto px-6 py-8">
          <button
            onClick={() => navigate('/dashboard')}
            className="back-button mb-4"
          >
            ← Back to Dashboard
          </button>
          <h1 className="text-4xl font-bold tracking-tight" style={{ fontFamily: "'Playfair Display', serif" }}>
            R2 Image Manager
          </h1>
          <p className="text-blue-100 mt-2 text-lg">Manage Cloudflare R2 storage images</p>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-400 via-indigo-300 to-purple-400"></div>
      </div>

      <div className="container mx-auto px-6 py-12">
        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <Card className="p-6 bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/30 dark:to-blue-800/30 border-blue-200 dark:border-blue-700">
            <div className="text-center">
              <div className="text-4xl font-bold text-blue-700 dark:text-blue-400">{stats.total_count}</div>
              <div className="text-sm text-blue-600 dark:text-blue-300 mt-1">Total Images</div>
            </div>
          </Card>
          <Card className="p-6 bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/30 dark:to-green-800/30 border-green-200 dark:border-green-700">
            <div className="text-center">
              <div className="text-4xl font-bold text-green-700 dark:text-green-400">{stats.linked_count}</div>
              <div className="text-sm text-green-600 dark:text-green-300 mt-1">Linked Images</div>
            </div>
          </Card>
          <Card className="p-6 bg-gradient-to-br from-red-50 to-red-100 dark:from-red-900/30 dark:to-red-800/30 border-red-200 dark:border-red-700">
            <div className="text-center">
              <div className="text-4xl font-bold text-red-700 dark:text-red-400">{stats.orphaned_count}</div>
              <div className="text-sm text-red-600 dark:text-red-300 mt-1">Orphaned Images</div>
            </div>
          </Card>
          <Card className="p-6 bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/30 dark:to-purple-800/30 border-purple-200 dark:border-purple-700">
            <div className="text-center">
              <div className="text-4xl font-bold text-purple-700 dark:text-purple-400">{stats.total_size_mb}</div>
              <div className="text-sm text-purple-600 dark:text-purple-300 mt-1">Total Size (MB)</div>
            </div>
          </Card>
        </div>

        {/* Filters and Search */}
        <Card className="p-6 mb-8 bg-white dark:bg-gray-800">
          <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
            <div className="flex gap-2">
              <Button
                onClick={() => setFilter('all')}
                className={filter === 'all' ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-gray-700'}
              >
                All ({stats.total_count})
              </Button>
              <Button
                onClick={() => setFilter('linked')}
                className={filter === 'linked' ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-700'}
              >
                Linked ({stats.linked_count})
              </Button>
              <Button
                onClick={() => setFilter('orphaned')}
                className={filter === 'orphaned' ? 'bg-red-600 text-white' : 'bg-gray-200 text-gray-700'}
              >
                Orphaned ({stats.orphaned_count})
              </Button>
            </div>

            <div className="flex gap-2 flex-1 md:max-w-md">
              <input
                type="text"
                placeholder="Search by filename, entry ID, or supplier..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
              <Button
                onClick={fetchImages}
                disabled={loading}
                className="bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? '⏳ Loading...' : '🔄 Refresh'}
              </Button>
            </div>
          </div>
        </Card>

        {/* Images List */}
        {loading ? (
          <div className="text-center py-12">
            <div className="text-2xl text-gray-600">Loading images...</div>
          </div>
        ) : filteredImages.length === 0 ? (
          <Card className="p-12 text-center bg-white dark:bg-gray-800">
            <div className="text-6xl mb-4">📁</div>
            <h3 className="text-2xl font-bold text-gray-700 mb-2">No images found</h3>
            <p className="text-gray-500">
              {searchTerm ? 'Try a different search term' : 'No images match the selected filter'}
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredImages.map((image) => {
              const imageType = getImageType(image);
              const typeBadge = getImageTypeBadge(imageType);

              return (
              <Card key={image.key} className={`p-6 ${
                image.is_orphaned
                  ? 'border-red-300 bg-red-50'
                  : imageType === 'voucher'
                  ? 'border-blue-300 bg-blue-50'
                  : imageType === 'jewellery'
                  ? 'border-purple-300 bg-purple-50'
                  : 'border-green-300 bg-green-50'
              }`}>
                {/* Image Preview */}
                <div
                  className="relative h-48 bg-gray-200 rounded-lg overflow-hidden mb-4 cursor-pointer hover:opacity-90 transition-opacity"
                  onClick={() => viewImage(image.key)}
                >
                  <img
                    src={convertToApiUrl(image.key)}
                    alt={image.key}
                    className="w-full h-full object-cover"
                    loading="lazy"
                    onError={(e) => {
                      e.target.src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="200" height="200"%3E%3Crect fill="%23f0f0f0" width="200" height="200"/%3E%3Ctext fill="%23999" x="50%25" y="50%25" text-anchor="middle" dy=".3em"%3EImage%3C/text%3E%3C/svg%3E';
                    }}
                  />
                  {/* Type Badge - Top Left */}
                  {!image.is_orphaned && (
                    <div className="absolute top-2 left-2">
                      <span className={`px-2 py-1 ${typeBadge.color} text-white text-xs rounded-full font-medium`}>
                        {typeBadge.icon} {typeBadge.label}
                      </span>
                    </div>
                  )}
                  {/* Status Badge - Top Right */}
                  <div className="absolute top-2 right-2">
                    {image.is_orphaned ? (
                      <span className="px-2 py-1 bg-red-600 text-white text-xs rounded-full">
                        🔴 Orphaned
                      </span>
                    ) : (
                      <span className="px-2 py-1 bg-green-600 text-white text-xs rounded-full">
                        🔗 {image.entry_count}
                      </span>
                    )}
                  </div>
                </div>

                {/* Image Details */}
                <div className="space-y-2 mb-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500">Filename:</span>
                    <span className="text-xs text-gray-700 truncate max-w-[200px]" title={image.key}>
                      {image.key}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500">Size:</span>
                    <span className="text-xs text-gray-700">{image.size_mb} MB</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500">Uploaded:</span>
                    <span className="text-xs text-gray-700">{formatDate(image.last_modified)}</span>
                  </div>
                </div>

                {/* Linked Entries */}
                {!image.is_orphaned && image.linked_entries.length > 0 && (
                  <div className="mb-4 p-3 bg-white dark:bg-gray-800 rounded-lg border-2 border-gray-300">
                    <div className="text-xs font-semibold text-gray-700 mb-3">Connected Entries:</div>
                    <div className="space-y-2 max-h-40 overflow-y-auto">
                      {image.linked_entries.map((entry, idx) => (
                        <div key={idx} className={`p-2 rounded-lg ${
                          entry.type === 'voucher' ? 'bg-blue-50 border border-blue-200' : 'bg-purple-50 border border-purple-200'
                        }`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1 mb-1">
                                <span className="text-xs font-semibold">
                                  {entry.type === 'voucher' ? '📄 Voucher' : '💎 Jewellery'}
                                </span>
                              </div>
                              {entry.supplier_name && (
                                <div className="text-xs text-gray-700 font-medium truncate">
                                  Supplier: {entry.supplier_name}
                                </div>
                              )}
                              <div className="text-[10px] text-gray-500 truncate" title={entry.entry_id}>
                                ID: {entry.entry_id?.substring(0, 20)}...
                              </div>
                            </div>
                            <Button
                              onClick={() => viewEntry(entry.entry_id)}
                              className={`text-[10px] px-2 py-1 text-white whitespace-nowrap ${
                                entry.type === 'voucher' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-purple-600 hover:bg-purple-700'
                              }`}
                            >
                              👁️ View
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-2">
                  <Button
                    onClick={() => viewImage(image.key)}
                    className="flex-1 bg-blue-600 hover:bg-blue-700 text-white text-sm py-2"
                  >
                    👁️ View
                  </Button>
                  <Button
                    onClick={() => handleDeleteImage(image.key, image.is_orphaned)}
                    className={`flex-1 text-white text-sm py-2 ${
                      image.is_orphaned
                        ? 'bg-red-600 hover:bg-red-700'
                        : 'bg-orange-600 hover:bg-orange-700'
                    }`}
                  >
                    {image.is_orphaned ? '🗑️ Delete' : '⚠️ Force Delete'}
                  </Button>
                </div>
              </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Image Modal */}
      {showImageModal && (
        <ImageModal
          imageUrl={currentImage}
          title="R2 Image Preview"
          onClose={() => setShowImageModal(false)}
        />
      )}

      {/* Accessible Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDialog.open}
        onOpenChange={(open) => setConfirmDialog({ ...confirmDialog, open })}
        title={confirmDialog.title}
        description={confirmDialog.description}
        onConfirm={confirmDialog.onConfirm}
        confirmText={confirmDialog.confirmText}
        confirmVariant={confirmDialog.confirmVariant}
      />
    </div>
  );
};

export default R2ImageManager;
